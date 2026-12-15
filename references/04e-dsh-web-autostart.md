# 04e · `dsh web` 开机自动启动（三端完整方案）

> **先看这一句**：只有走「`dsh web` 当宿主」（例如 Linux 无桌面版，或主动选择命令行网页模式）时才需要配这篇。**用官方 DS Bot 手机 App（Phone link）远程不需要 `dsh web` 开机自启**，不要再为手机远程去配它（手机远程直接看 `references/04d-mobile-remote-access.md`）。

## 一、前置铁律（三端通用，先看再动手）

1. **只适用于以 `dsh web` 作为宿主的场景**（路线 B 命令行网页模式、Linux 无桌面服务器，或明确选用备选 `dsh web` 方案的学员）。
   **走桌面版（含使用官方 DS Bot 手机 App 远程）的学员直接用桌面端内置自启，不要看这篇。**
2. 🔴 **严禁 Desktop 与 `dsh web` 同时跑**：两者共用同一把 `state.lock`，会互相顶掉（表现：网页打不开、会话被抢）。
3. 配自启**之前，先停掉前台终端里手动跑的 `dsh web`**（`Ctrl+C`），否则端口冲突。
4. 永远只监听本机：`--host 127.0.0.1 --port 3100`，**严禁 `0.0.0.0` 暴露公网**（外网走 `04d` 的隧道/Tailscale）。
5. 任何本机常驻服务**写入前先向学员确认**，并当场给出对应的一键卸载命令。

通用验活（三端一样）：`curl -sI http://127.0.0.1:3100` 返回 `HTTP/...` 头即通；连不上先看日志，再查是不是又被桌面端抢了锁。

## 二、macOS：用户级 `LaunchAgent` + `Aqua` 会话

**为什么必须 `LimitLoadToSessionType=Aqua`**：只有绑到图形桌面会话，服务起来后才有桌面权限去操作浏览器与桌面软件。不写这一项，或在 SSH 里 `launchctl load`，服务会跑在无 GUI 的会话里——浏览器自动化、需要界面的操作全部失败。

1. 建文件 `~/Library/LaunchAgents/com.local.dsh-web.plist`（把 `<DSH_BIN>` 换成 `which dsh` 的真实路径、`<HOME>` 换成 `/Users/<你的用户名>`）：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.local.dsh-web</string>
  <key>ProgramArguments</key>
  <array>
    <string><DSH_BIN></string>
    <string>web</string><string>--no-open</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>3100</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:<HOME>/.local/bin</string>
    <key>HOME</key><string><HOME></string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
  <key>StandardOutPath</key><string><HOME>/.dsh/logs/dsh-web.log</string>
  <key>StandardErrorPath</key><string><HOME>/.dsh/logs/dsh-web.log</string>
</dict>
</plist>
```

2. 命令（一次一套，逐条执行）：
```bash
mkdir -p ~/.dsh/logs
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.local.dsh-web.plist   # 加载
launchctl print gui/$(id -u)/com.local.dsh-web                                    # 查状态
curl -sI http://127.0.0.1:3100                                                    # 验活
launchctl kickstart -k gui/$(id -u)/com.local.dsh-web                             # 重启
launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.local.dsh-web.plist     # 卸载
```
3. 看日志 `tail -f ~/.dsh/logs/dsh-web.log`；坑：改完 plist 必须 `bootout` 再 `bootstrap` 才生效，**别用已废弃的 `launchctl load`**。

## 三、Windows 10/11：任务计划程序（Task Scheduler）

**为什么必须「仅用户登录时运行」且严禁 SYSTEM 账户**：SYSTEM 账户不在你的桌面会话里，拿不到用户配置目录与 GUI 桌面，浏览器操作、Obsidian 联动全会失败；用当前用户 + Interactive 才和手动打开时一样。

1. 用 PowerShell（普通窗口即可，不需要管理员）建任务：
```powershell
$dsh   = (Get-Command dsh).Source
$log   = "$env:USERPROFILE\.dsh\logs\dsh-web.log"
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null

$act = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -Command `"& '$dsh' web --no-open --host 127.0.0.1 --port 3100 *> '$log'`""
$trg = New-ScheduledTaskTrigger -AtLogOn
$set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0

Register-ScheduledTask -TaskName "dsh-web" -Action $act -Trigger $trg -Settings $set `
  -Description "dsh web local 127.0.0.1:3100" -Force
```
2. 查状态 / 手动启停 / 卸载：
```powershell
Get-ScheduledTask -TaskName "dsh-web" | Format-List TaskName,State
Start-ScheduledTask -TaskName "dsh-web"
Stop-ScheduledTask  -TaskName "dsh-web"
Unregister-ScheduledTask -TaskName "dsh-web" -Confirm:$false
```
3. 验活：`curl.exe -sI http://127.0.0.1:3100`（Windows 自带 `curl.exe`，别用 `curl` 别名）。
4. 看日志：`Get-Content "$env:USERPROFILE\.dsh\logs\dsh-web.log" -Tail 50 -Wait`
5. 坑：不要勾「不管用户是否登录都运行」（会切非交互会话、丢桌面能力）；日志别写 `C:\` 根，多分区写 `D:\logs\`；`dsh` 必须绝对路径（任务环境不继承终端 PATH）。

## 四、Linux：`systemd --user` + `loginctl enable-linger`

1. 防「退出 SSH 就掉进程」——先开 linger：
```bash
loginctl enable-linger "$USER"
```
2. 建 `~/.config/systemd/user/dsh-web.service`（`<DSH_BIN>` 用 `which dsh` 替换）：
```ini
[Unit]
Description=dsh web local 127.0.0.1:3100
After=network-online.target

[Service]
Type=simple
ExecStart=<DSH_BIN> web --no-open --host 127.0.0.1 --port 3100
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
Restart=on-failure
RestartSec=5
# 桌面机保留显示会话（无桌面服务器删掉这两行）
Environment=DISPLAY=:0
Environment=WAYLAND_DISPLAY=wayland-0

[Install]
WantedBy=default.target
```
3. 命令：
```bash
systemctl --user daemon-reload && systemctl --user enable --now dsh-web   # 启用并启动
systemctl --user status dsh-web                                          # 查状态
journalctl --user -u dsh-web -n 50                                       # 查日志
systemctl --user restart dsh-web                                          # 重启
systemctl --user disable --now dsh-web && rm ~/.config/systemd/user/dsh-web.service   # 卸载
```
4. 验活：`curl -sI http://127.0.0.1:3100`
5. 坑：不 `enable-linger` 时用户服务在最后一个会话退出后会被杀；无桌面机器若保留 `DISPLAY` 会启动失败，删掉那两行。

## 五、三端对照与验收

| 项 | macOS | Windows | Linux |
|---|---|---|---|
| 载体 | `LaunchAgent`（Aqua） | 任务计划程序 | `systemd --user` |
| 开机自启 | `RunAtLoad` | `-AtLogOn` | `enable --now` |
| 崩溃重拉 | `KeepAlive` | 勾「失败后重启」或 `-ExecutionTimeLimit 0` + 计划 | `Restart=on-failure` |
| 日志 | `~/.dsh/logs/dsh-web.log` | 同（或非 C 盘） | `journalctl --user -u dsh-web` |
| 卸载 | `launchctl bootout` | `Unregister-ScheduledTask` | `disable --now` + 删 unit |

**验收清单**
- [ ] 走路线 B、桌面端已关（无 `state.lock` 抢锁）；只监听 `127.0.0.1:3100`
- [ ] 重启后自动起来，`curl -sI` 返回 HTTP 头
- [ ] 日志能看出启动过程且无报错
- [ ] 已给出一键卸载命令并实测过
- [ ] 会话正确（macOS Aqua / Windows 当前用户 Interactive / Linux 已 linger）
