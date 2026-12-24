# 09 · Windows 与 Linux 专项实操与避坑

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。

> 通用步骤见 `00`–`07`；本篇只写「在这两个系统上容易翻车的地方」。界面路径一律中文在前。

## 零、版本与芯片门槛（本篇两系统的闸门）

**先核对，不达标先升级系统，别硬装。** 完整分流规则见 `references/00-deployment-fork.md` 的「三大系统的版本门槛与芯片兼容矩阵」。

| 系统 | 硬门槛 | 推荐 | 不达标怎么办 |
|---|---|---|---|
| Windows | Win10 **64 位 Build ≥ 19041** 或 Win11 64 位 | Win10 **22H2（19045）** / Win11 | Win7 / 8 / 32 位 / Build < 19041 → 红灯，先升 Win11 |
| Linux | 64 位；**glibc ≥ 2.28 + 内核 ≥ 4.18**（不支持 Alpine 等 `musl` 发行版） | Ubuntu 22.04+ / Debian 12 / Fedora 38+（glibc ≥ 2.34） | 低于门槛或命中 `musl` → 红灯，先换发行版 |

- **Windows 10 22H2**：绿灯完整支持；温和提示「Win10 已结束常规支持，硬件达标建议抽空升 Win11」。
- **Linux 无原生桌面包** → 自动走路线 B（命令行 + 插件）；`ego-lite` 无 Linux 版 → 用 Chrome / Edge / Chromium + Obsidian Web Clipper；桌面自动化**优先 X11**。
- **macOS 不在本篇**（其 Apple Silicon / Intel 分流见 `references/00-deployment-fork.md`；Intel Mac 自动引导路线 B 并跳过 MLX 本地模型）。

## 一、Windows 10 / 11 专项

### 1. 中文用户名与避开 C 盘
**先探测**（`probe.ps1` 自动做）：家目录是否 `C:\Users\<中文名>`；有无 `D:` / `E:` 等非系统盘及余量。有非系统盘 → **一律迁到非 C 盘纯英文目录**（例 `D:\MyAIKB`、`D:\dev\`）。

**迁移清单（一条条设，别只搬知识库；须用户同意后执行，无需管理员权限）**
```powershell
npm config set prefix "D:\dev\npm-global"
npm config set cache  "D:\dev\cache\npm"
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath -notlike '*D:\dev\npm-global*') {
  [Environment]::SetEnvironmentVariable('Path', "$userPath;D:\dev\npm-global", 'User')
}
setx UV_CACHE_DIR  "D:\dev\cache\uv"
setx PIP_CACHE_DIR "D:\dev\cache\pip"
# 重开终端后验证：
npm config get prefix
where.exe dsh
```
- **撤销方式**：`npm config delete prefix`、`npm config delete cache`，再从用户级 `Path` 中移除 `D:\dev\npm-global`。
- **`dsh.ps1` 被执行策略拦截**：改用 `dsh.cmd`，或用 `pwsh -NoProfile -ExecutionPolicy Bypass -File` 单次执行，不要放宽全局执行策略。
- 装桌面软件时**把默认 `C:\...` 改成 `D:\...`**：桌面端、Obsidian、ego-lite、Node、Python 全部照此。
- 路径只用英文与数字，**别用中文和空格**；设完变量要**重开终端**才生效。

### 2. PowerShell 7 与防乱码
- 需要 `pwsh` 时：`winget install Microsoft.PowerShell`
- 跑脚本统一**单次放行**，绝不改全局执行策略：
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\probe.ps1
  ```
- 中文乱码三处一起治：`[Console]::OutputEncoding = [Text.Encoding]::UTF8`、`$env:PYTHONUTF8 = 1`、`chcp 65001`；再确认终端字体与「区域 → 使用 Unicode UTF-8」已开。
- Git 两项必配（防换行符改脏文件、防长路径报错）：
  ```bash
  git config --global core.autocrlf input
  git config --global core.longpaths true
  ```

### 3. Obsidian 官方命令行（v1.12.4+）
1. **设置 → 通用** → 打开「命令行」开关。
2. 点「**注册**」→ 官方自动生成 `Obsidian.com` 重定向器并写入 PATH。
3. **重启终端**，`obsidian version` 有版本号才算通。
4. 坑：`Obsidian.exe` 不打印输出，会误判成没反应——**一律用 `Obsidian.com`**。

## 二、Linux 专项

### 1. 包管理器别搞混
| 发行版 | 装包 |
|---|---|
| Debian / Ubuntu | `sudo apt install` |
| Fedora / RHEL / Rocky | `sudo dnf install` |
| Arch / Manjaro | `sudo pacman -S` |

- 用户级工具统一放 `~/.local/bin` 并确保写进 shell 配置：
  ```bash
  mkdir -p ~/.local/bin
  echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc   # zsh 用户写 ~/.zshrc
  source ~/.bashrc
  ```

### 2. Obsidian 官方包选型与命令行
官方提供 `.deb` / AppImage / Snap / Flatpak；注册命令行时落 `~/.local/bin/obsidian`。

| 包形 | 结论 |
|---|---|
| `.deb` | ✅ **首选**（系统集成最好、命令行最稳） |
| AppImage | ✅ **次选**（免安装，自己放 `~/.local/bin` 并 `chmod +x`） |
| Snap | ⚠️ 可用但沙箱限制多 |
| Flatpak | ❌ **避坑**：沙箱会阻断外部命令行与脚本访问仓库 |

- **Ubuntu 24.04 跑 AppImage 报沙箱错**（`SUID sandbox` / 权限）→ 加参数：`./Obsidian-*.AppImage --no-sandbox`
- **无桌面纯服务器**：没有图形界面就没有 Obsidian 进程 → 自动降级**纯文件读写**（`defuddle` / `knap` 照常用，建目录、写笔记、双链正常，只是拿不到实时反链与元数据查询）。必须如实告知用户已降级。

### 3. 凭据库降级（备份口令怎么存）
| 环境 | 做法 |
|---|---|
| 有桌面 | `gnome-keyring` + `secret-tool`，`restic --password-command "secret-tool lookup service backup"` |
| 无桌面 / keyring 未解锁 | 降级口令文件：`chmod 600 ~/.config/restic/pw`，`restic --password-file ~/.config/restic/pw` |

- 口令文件权限必须 600，并提醒离线备份进密码管理器（**丢了口令 = 备份永久打不开**）。

## 三、两平台验收清单
- [ ] 中文家目录 / 单 C 盘已识别并给迁移方案（Windows）
- [ ] 知识库与各类缓存都在非系统盘纯英文路径（Windows）
- [ ] `pwsh` 可用；脚本单次 `-ExecutionPolicy Bypass -File`；中文不乱码
- [ ] Git 已配 `core.autocrlf input` 与 `core.longpaths true`
- [ ] Obsidian 命令行已注册，重启终端后 `obsidian version` 有输出
- [ ] Linux 用 `.deb` 或 AppImage，未用 Flatpak；无桌面机已声明降级
- [ ] 备份口令存储方式已定（keyring 或 600 口令文件）并离线备份

### 4. Windows 私有目录 ACL 与知识库状态目录（2.15.0）

- `~/.dsbot-hive`、`~/.dsbot-hive/kb` 及 `kb-private` 这类受管目录在 Windows 上用**受保护 DACL**：`SE_DACL_PROTECTED` + 恰一条当前用户完全控制 ACE（目录带 `OICI` 继承位，文件不带），不继承 `Users`/`Authenticated Users` 的 ACE。这是 `win_native.py` 的 `private_dir_ok` / `checked` 判据；不要手工 `icacls` 改成继承式 ACL。
- 2.14.0 存量目录若缺 `OICI`（旧 `native.mkdir` 建的「私有但无继承位」目录），首次 `channel select`、`kb index` 或 `kb serve` 会自动 `harden_dir` 硬修，无需手工迁移；修完 `node scripts/kb-engine.mjs status --json` 的 `permsOk` 应为 `true`、`permsMode` 为 `acl`。
- 写路径（`kb index` / `kb compile` / `kb serve`）在无法把状态目录变成私有 ACL 时 **fail-closed**（`KB_STATE_DIR_UNSAFE` / `KB_TOKEN_UNSAFE`）：常见原因是状态目录在 FAT32/exFAT、非本机盘（UNC / `\\?\`）或没有 `WRITE_OWNER`。请把 `--state` 指回用户目录内的 NTFS 路径；属主为 Administrators 的旧目录，以管理员运行一次或迁回用户自有目录。读路径（`status` / `search`）仍 fail-open，只报 `permsOk:false|null` 与警告。
- 状态目录 `index.sqlite` 的严格证据在 `kb index --json` 的 `strict` 字段（`{ok,mode,files}`）：`files` 三项 `name` 依次 `index.sqlite` / `index.sqlite-wal` / `index.sqlite-shm`，均 `present:true, strict:true`。命令返回后 SQLite 会正常删除 `-wal`/`-shm`（缺失按跳过，不算失败），只要求 `index.sqlite` 仍为私有。
- 默认 `kb-engine status` 不做 ACL 探测（`permsChecked:false`）；`status` 与 `private status` 显式带 `perms:true` 才返回 `permsOk/permsMode/permsFiles`；HTTP `/health` 同样实测，`/search` 零探测。

## 脚本报错怎么修

三端脚本对应关系与六类报错的三段式处理见 `references/15-script-troubleshooting.md`；修不好时让学员跑 `node scripts/collect-env.mjs` 把输出整段贴回（不含密钥）。
