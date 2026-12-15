# 04d · 手机端远程控制本机（首选官方 DS Bot 手机 App）

> **首选官方 DS Bot 手机 App（Phone link）**：电脑端扫码一次即可长期自动连，走官方加密中继，**不用切 `dsh web`、不用开端口、不用 SSH 隧道、不用装第三方 `dsh-Go`**。旧的 `dsh-Go + dsh web + SSH/Tailscale` 方案已降级为文末备选。

## 一、首选路径：官方 DS Bot 手机 App（Phone link）

### 1. 原理与好处

- 走官方 Relay（`wss://relay.dsbot.app/v1/link`）端到端加密转发；
- 电脑只主动连出去，不监听外网端口 → **不需要公网 IP、不需要端口转发、不需要 SSH 隧道、不需要从桌面版切到 `dsh web`、也不需要配 `dsh web` 开机自启**。

### 2. 前提与下载

- **前提**：电脑上的 DS Bot 宿主（DeepSeek Harness 桌面版）保持开启，且电脑能连外网。
- **官方 Android App（Android beta，约 59 MB）**：
  [DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
  > 说明：最新 alpha（`v0.4.13-alpha.3`）发布页中该 Android APK 未变；目前仅提供 Android beta，暂未提供 iOS 版。

### 3. 四步连上（照界面原文点）

1. 电脑端打开 DS Bot：**设置 → 连接 → 手机**（英文：`Settings → Connections → Mobile`）。
2. 打开「**手机访问**」开关。
3. 点「**配对手机**」→ 点「**显示二维码**」（一次性配对码，几分钟后自动失效）。
4. 手机装好官方 DS Bot App，按提示「**用手机上的 DS Bot App 扫这个码**」。

> 界面提示：**手机扫码一次就行，以后会自动连接**。随时想解绑，在电脑端「**手机**」列表里移除对应设备即可。

### 4. 安全提醒（必读）

- 配对新手机、移除已配对手机**只能在电脑端操作**，手机端无权自行解绑或加设备。
- 配对二维码为一次性凭证且几分钟过期，**严禁截图发到公开聊天、群聊或社交平台**。
- 手机丢失时，第一时间在电脑端「设置 → 连接 → 手机」列表里移除该设备。

**验通标准**：手机切到蜂窝移动网络（断开同 Wi-Fi），打开 DS Bot 手机 App 给主 Bot 发一句话并收到正常回复。

---

## 二、备选 / 老办法（第三方，非必须）

> ⚠️ **第三方方案，非必须**——仅在官方手机 App 不适用时（例如使用 iOS 手机、Linux 无桌面服务器、或明确需要私有直连 / 自建隧道）才考虑；**用官方手机 App 请跳过本节**。

### 方案对比

| 备选方案 | 适用前提 | 成本 |
|---|---|---|
| **A. `0.4.8+` 原生通道（Tailscale Serve / 托管 SSH / 自建 Relay）** | 已有 Tailscale 或云服务器，不想手动写守护 | 0 元或已有服务器 |
| **B. 第三方 `dsh-Go` + `dsh web` + Tailscale / SSH 反向隧道** | 需网页/命令行模式并发或无桌面 Linux | 0 元（Tailscale）或云服务器 |

### 防抢锁铁律（仅走 `dsh web` 备选方案时必读）

- **桌面端与 `dsh web` 共用同一把 `state.lock`，同时跑会互相顶掉**（表现：网页打不开、会话被抢）。
- 走 `dsh web` 时必须关掉桌面端，仅跑 `dsh web --host 127.0.0.1 --port 3100`；开机自启见 `references/04e-dsh-web-autostart.md`。
- 若用第三方 `dsh-Go`，选 **SSH +「只连接」模式**直连 `127.0.0.1:3100`，不要让手机端再拉起实例。

### 备选 A：原生直连通道（Tailscale Serve / 托管 SSH）

1. **Tailscale（推荐，零公网暴露）**：电脑与手机同登一个 Tailscale 账号拿到 `100.x.x.x` 私网 IP；在设置里优先选 **Serve**（仅私网可达，非必要不开 Funnel 公网口），或由手机直连私网地址。
2. **托管 SSH 隧道**：有云服务器时，在客户端配置服务器与端口，由客户端托管保活，不必手写守护脚本。

### 备选 B：手动 SSH 反向隧道（仅限有云服务器且需手动掌控时）

1. **电脑开 SSH**：macOS（系统设置 → 通用 → 共享 → 远程登录）/ Windows（可选功能 → OpenSSH 服务器）/ Linux（`sshd`）。
2. **服务器端最小权限账号（禁止 shell）**：
   ```bash
   sudo useradd -m -s /usr/sbin/nologin tunnel
   sudo mkdir -p /home/tunnel/.ssh && sudo chmod 700 /home/tunnel/.ssh
   # authorized_keys 中限制：restrict,port-forwarding,permitlisten="*:22222"
   ```
   `sshd` 配置开启心跳保活（`ClientAliveInterval 30`、`ClientAliveCountMax 3`），安全组放行 `22222`。
3. **电脑端独立密钥与守护**：隧道密钥与手机密钥分开生成（Ed25519 + 口令）；macOS `LaunchAgent` 须带 `-F /dev/null -o ControlMaster=no -o ControlPath=none`，Windows 用任务计划程序，Linux 用 `systemd --user`。
4. **手机端连接**：`dsh-Go` 填服务器公网 IP、映射端口 `22222`、电脑用户名、手机私钥及目标端口 `3100`。

### 备选方案安全硬红线

1. **严禁**把 `dsh web` 绑到 `0.0.0.0` 裸露公网，本地永远只监听 `127.0.0.1`。
2. **严禁**把私钥发进聊天窗；传输手机私钥验通后立刻删除临时副本（`chmod 600` 保护本地私钥）。
3. 隧道账号必须 `nologin`，绝不给 shell 权限；第三方会话用完即断。

---

## 三、排障对照

| 现象 | 先查 |
|---|---|
| 官方 App 扫码失败 / 提示失效 | 配对二维码几分钟即失效，在电脑端重新点「显示二维码」再扫 |
| 官方 App 提示离线 / 发消息无回复 | 电脑是否休眠或关掉了 DS Bot 桌面端；电脑能否正常访问外网（`relay.dsbot.app`） |
| 换了新手机或手机丢失 | 在电脑端「设置 → 连接 → 手机」列表移除旧设备，再重新配对 |
| （备选）`dsh web` 网页打不开 / 会话被顶 | 是否同时开着桌面端导致抢 `state.lock`；端口是否为 `3100` |
| （备选）SSH 隧道反复重连或权限报错 | macOS `LaunchAgent` 补 `ControlMaster=no`；私钥执行 `chmod 600` |

## 四、本步验收清单

- [ ] 首选方案：电脑端已开「手机访问」并完成「配对手机 → 显示二维码」扫码
- [ ] 首选方案：手机断 Wi-Fi 走蜂窝网可正常对话并收到回复；了解在电脑端移除设备的方法
- [ ] （仅备选 `dsh web`）桌面端已关闭、仅监听 `127.0.0.1:3100`、未裸露公网、临时私钥副本已删除
