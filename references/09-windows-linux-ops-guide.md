# 09 · Windows 与 Linux 专项实操与避坑

> 通用步骤见 `00`–`07`；本篇只写「在这两个系统上容易翻车的地方」。界面路径一律中文在前。

## 零、版本与芯片门槛（本篇两系统的闸门）

**先核对，不达标先升级系统，别硬装。** 完整分流规则见 `references/00-deployment-fork.md` 的「三大系统的版本门槛与芯片兼容矩阵」。

| 系统 | 硬门槛 | 推荐 | 不达标怎么办 |
|---|---|---|---|
| Windows | Win10 **64 位 Build ≥ 19041** 或 Win11 64 位 | Win10 **22H2（19045）** / Win11 | Win7 / 8 / 32 位 / Build < 19041 → 红灯，先升 Win11 |
| Linux | 64 位；**glibc ≥ 2.28 + 内核 ≥ 4.18** | Ubuntu 22.04+ / Debian 12 / Fedora 38+（glibc ≥ 2.34） | 低于门槛 → 红灯，先换发行版 |

- **Windows 10 22H2**：绿灯完整支持；温和提示「Win10 已结束常规支持，硬件达标建议抽空升 Win11」。
- **Linux 无原生桌面包** → 自动走路线 B（`dsh web` + `systemd --user`）；`ego-lite` 无 Linux 版 → 用 Chrome / Edge / Chromium + Obsidian Web Clipper；桌面自动化**优先 X11**。
- **macOS 不在本篇**（其 Apple Silicon / Intel 分流见 `references/00-deployment-fork.md`；Intel Mac 自动引导路线 B 并跳过 MLX 本地模型）。

## 一、Windows 10 / 11 专项

### 1. 中文用户名与避开 C 盘
**先探测**（`probe.ps1` 自动做）：家目录是否 `C:\Users\<中文名>`；有无 `D:` / `E:` 等非系统盘及余量。有非系统盘 → **一律迁到非 C 盘纯英文目录**（例 `D:\MyAIKB`、`D:\dev\`）。

**迁移清单（一条条设，别只搬知识库）**
```powershell
npm config set cache D:\dev\cache\npm
setx UV_CACHE_DIR  D:\dev\cache\uv
setx PIP_CACHE_DIR D:\dev\cache\pip
```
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

### 4. `dsh web` 常驻保活
- **前台跑时最小化，别关那个窗口**——关窗即断服务。
- 长期自启见 `references/04e-dsh-web-autostart.md`（含完整命令）；简述走「**任务计划程序**」：触发器=登录时；操作=`pwsh` 跑 `dsh web --port 3100`；勾选「**只在用户登录时运行**」（保留桌面 GUI 会话权限；勾「不管用户是否登录」会拿不到桌面会话，网页可能起不来）。

### 5. OpenSSH 服务器与私钥权限
```text
设置 → 系统 → 可选功能 → 添加功能 → OpenSSH 服务器 → 安装
services.msc → OpenSSH SSH Server → 启动类型「自动」→ 启动
防火墙入站放行 TCP 22（或自定端口）
```
- 私钥权限必须收紧，否则 OpenSSH 直接拒用：
  ```powershell
  icacls "$env:USERPROFILE\.ssh\id_ed25519" /inheritance:r /grant:r "$env:USERNAME:R"
  ```
- 反向隧道（有云服务器时），`-F NUL` = 不读用户配置、避免被本地配置干扰：
  ```powershell
  ssh -N -R 22222:localhost:3100 tunnel@<服务器> -F NUL -o ServerAliveInterval=15 -o ExitOnForwardFailure=yes
  ```
- **没有云服务器就上 Tailscale**，别折腾隧道。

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

### 3. `dsh web` 与反向隧道保活（`systemd --user`）
1. 防「退出 SSH 就掉进程」：`loginctl enable-linger "$USER"`
2. 写 `~/.config/systemd/user/dsh-web.service`：
   ```ini
   [Unit]
   Description=dsh web local
   [Service]
   ExecStart=/usr/bin/env dsh web --port 3100
   Restart=on-failure
   RestartSec=5
   [Install]
   WantedBy=default.target
   ```
   ```bash
   systemctl --user daemon-reload && systemctl --user enable --now dsh-web
   systemctl --user status dsh-web
   ```
3. **桌面机**要在服务里保留显示会话，否则起不了窗口：`Environment=DISPLAY=:0`、`Environment=WAYLAND_DISPLAY=wayland-0`
4. 反向隧道也走用户服务，命令**必须**带三个参数（否则连接复用会死循环重连）：
   ```bash
   ssh -N -R 22222:localhost:3100 tunnel@<服务器> -F /dev/null -o ControlMaster=no -o ControlPath=none -o ServerAliveInterval=15 -o ExitOnForwardFailure=yes
   ```

### 4. 凭据库降级（备份口令怎么存）
| 环境 | 做法 |
|---|---|
| 有桌面 | `gnome-keyring` + `secret-tool`，`restic --password-command "secret-tool lookup service backup"` |
| 无桌面 / keyring 未解锁 | 降级口令文件：`chmod 600 ~/.config/restic/pw`，`restic --password-file ~/.config/restic/pw` |

- 口令文件权限必须 600，并提醒离线备份进密码管理器（**丢了口令 = 备份永久打不开**）。
- 🔴 **严禁**把 `dsh web` 绑 `0.0.0.0` 暴露公网；本地只监听 `127.0.0.1`，外网走隧道或 Tailscale。

## 三、两平台验收清单
- [ ] 中文家目录 / 单 C 盘已识别并给迁移方案（Windows）
- [ ] 知识库与各类缓存都在非系统盘纯英文路径（Windows）
- [ ] `pwsh` 可用；脚本单次 `-ExecutionPolicy Bypass -File`；中文不乱码
- [ ] Git 已配 `core.autocrlf input` 与 `core.longpaths true`
- [ ] Obsidian 命令行已注册，重启终端后 `obsidian version` 有输出
- [ ] `dsh web` 保活已定（Windows 任务计划 / Linux `systemd --user`），重启能自起
- [ ] Linux 用 `.deb` 或 AppImage，未用 Flatpak；无桌面机已声明降级
- [ ] 备份口令存储方式已定（keyring 或 600 口令文件）并离线备份
- [ ] 端口未暴露公网，隧道参数齐全

## 脚本报错怎么修

三端脚本对应关系与六类报错的三段式处理见 `references/15-script-troubleshooting.md`；修不好时让学员跑 `node scripts/collect-env.mjs` 把输出整段贴回（不含密钥）。
