# 04c · 知识库档位、本机备份与可选异地副本

> 没有 NAS 或外置硬盘完全没问题，先在本机跑起来就行。你的知识库、工作台和自动备份默认全都保存在这台电脑本机目录里，防误删、防改乱和恢复演练在单机上就能完整跑通；以后哪天手头有了移动硬盘或网络存储，改一行路径就能多加一份异地副本。

## 一、四档渐进（全本机闭环，外置存储纯可选）

| 档 | 内容 | 依赖 | 适合谁 |
|---|---|---|---|
| **Tier 0** | Obsidian + 7+1 目录 + 剪藏 + 本机 Git 快照 | **零 Node** | 8 GB 机器、纯小白（**必过底线**） |
| **Tier 1** | 加命令行 + 网页正文抽取（`defuddle`）+ 模板渲染（`knap`） | Node ≥ 20 | 想批量剪藏、批量生成笔记 |
| **Tier 2** | 本地知识库引擎：全文检索、向量检索、每日消化卡 | Node + Python | 库变大、要 AI 精准召回 |
| **Tier 3** | 加密增量备份（`restic`）与可选异地副本 | **本机目录即可**（外置盘 / NAS 可选） | 想要加密历史快照或额外异地副本 |

**先做 Tier 0，跑顺了再往上加。** 绝大多数人不需要一次性上到 Tier 3，也不需要为此买任何外置硬件。

## 二、Tier 0：零依赖底线

1. Obsidian + 目录骨架（`04b`）+ 剪藏。
2. 本机 Git 快照（不需要远端）：
   ```bash
   cd <仓库路径>
   git init && git add -A && git commit -m "init vault"
   ```
   Windows 用 Git Bash 或装 Git for Windows。
3. 每周一次：`git add -A && git commit -m "weekly"`。本机 Git 历史可以防误改误删；若还想防整机硬盘损坏，日后可再加一份异地副本。

## 三、Tier 1：Node ≥ 20 + 国内源

```bash
node -v                                  # 需 ≥ 20，推荐 22 LTS / 24 LTS
npm config set registry https://registry.npmmirror.com
npm install -g defuddle knap --registry=https://registry.npmmirror.com
defuddle --version && knap --version
```

- `defuddle`：把网页抽成干净 Markdown（剪藏流水线用）。
- `knap`：模板 + JSON/CSV 批量生成 Markdown（批量建档用）。
- 两者都是**可选增强**，装不上不影响 Tier 0 使用。

## 四、Tier 2：本地知识库引擎（预留）

- 定位：热层（Markdown）与检索全在本机跑，8 GB 机器默认**纯全文检索（FTS5）、关掉向量模型**，保证零常驻内存压力。
- 现在不做任何安装，只登记到 `state.json` 的 `tier`，等通用版本发布后按迁移说明接入。
- 接入时遵守：不动已写的笔记结构、不改 frontmatter 字段名、增量建索引可中断可重跑。

## 五、Tier 3：两级备份（本机默认 + 异地副本可选）

### 5A · 本机备份与恢复演练（默认，无需任何外置盘）

默认本机备份根目录为 `~/.dsbot-hive/backups/`（Windows 推荐 `<工作目录>\backups\`，单 C 盘回落 `%USERPROFILE%\.dsbot-hive\backups\`），零外置设备即可跑通加密快照与恢复演练：

1. **装有 `restic`（可选加密增量）**：直接在本机建加密仓库并演练还原（口令不落明文）：
   ```bash
   mkdir -p ~/.dsbot-hive/backups && chmod 700 ~/.dsbot-hive/backups
   restic init --repo ~/.dsbot-hive/backups/restic-repo
   restic backup "<仓库路径>" --repo ~/.dsbot-hive/backups/restic-repo
   restic snapshots --repo ~/.dsbot-hive/backups/restic-repo
   restic restore latest --target "<临时还原目录>" --repo ~/.dsbot-hive/backups/restic-repo
   ```
   从临时还原目录打开一篇笔记确认可读，演练即通过。
2. **未装 `restic`（零依赖打包兜底）**：不装 `restic` 也能正常备份，直接运行 `bash scripts/dsh-state-backup.sh` 即可自动在本机 `~/.dsbot-hive/backups/dsh-state-backup/` 生成 `0600` 权限 `.tar.gz` 备份包并按日轮转。

### 口令不进明文的三种做法（仅启用 `restic` 时）

| 平台 | 做法 |
|---|---|
| macOS | 存钥匙串，用 `--password-command "security find-generic-password -s <service> -a <account> -w"` |
| Windows | 用 DPAPI 加密后由包装脚本解密，`--password-command` 指向包装脚本 |
| Linux | `secret-tool` 取密码，`--password-command "secret-tool lookup service backup"`（无桌面降级 `chmod 600` 口令文件） |

**重要提醒**：`restic` 口令必须离线备份进你自己的密码管理器（丢了口令将无法打开加密快照）。

### 5B · 进阶可选：外置盘 / NAS 异地副本（仅在已有设备且主动需要时配置）

- **只在用户主动提起外置硬盘 / NAS，或询问「如何防整机硬盘损坏」时才引导本节；平时安装绝不主动追问。**
- 统一使用中性术语（外置硬盘 / 移动存储 / NAS / 网络共享目录 SMB / WebDAV / NFS），**不绑定、不提及任何具体品牌或型号**。
- 做法：
  1. 确认目标挂载路径已可读写（先写一个 64 字节小文件 → 读回 → 删除测试通过再继续）。
  2. 将 `BACKUP_DEST` 或 `RESTIC_REPO` 改指向该挂载路径（或把本机 `~/.dsbot-hive/backups/restic-repo` 定期同步出一份异地副本）。
  3. 仅备份加密后的 `restic` 仓库或归档包，**绝不把正在编辑的 Obsidian 活库直接放进任何第三方同步网盘**。

## 六、日常备份与健康巡检（团队状态同样默认本机备份）

知识库记录的是你的内容资产，DSH 数据目录（默认 `~/.dsh`）记录的是 Bot 配置、群、记忆和定时任务。两样都建议纳入本机自动备份，防误删改乱；日后有外置存储时可再加异地副本。

- **macOS / Linux 脚本**：`scripts/dsh-state-backup.sh`
  - 开箱零配置：`BACKUP_DEST` 默认 `~/.dsbot-hive/backups`（不存在自动创建 `0700` 目录，内置防自包含排除）；
  - 可选覆盖变量：`BACKUP_DEST`（改为其他本机盘或挂载点）、`RESTIC_REPO`（指向本机或异地加密仓库）、`RESTIC_PWCMD`、`SMB_URL`（仅用户主动使用网络共享时选填）。
  - 定时触发：macOS 可套用 `templates/autostart/macos-state-backup.plist.tmpl`（默认每天 03:10）；Linux 用 `systemd --user` timer。
- **Windows 零依赖单行备份（默认本机非 C 盘目录）**：
  ```powershell
  $dest = "D:\ai-team\backups\dsh-state-backup"
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  Compress-Archive -Path "$env:USERPROFILE\.dsh" -DestinationPath "$dest\dsh-state-$(Get-Date -f yyyyMMdd-HHmmss).zip" -Force
  ```
  （仅单 C 盘时改用 `"$env:USERPROFILE\.dsbot-hive\backups\dsh-state-backup"`；日后接了移动硬盘，只需把 `$dest` 改成移动硬盘路径即可。）
- **配套体检**：`scripts/dsh-health-check.sh` 默认仅在已启用定时备份或存在备份记录时检查 48 小时新鲜度，未开定时备份的单机零假告警；磁盘余量低于 10% 或已配置的服务探活异常时才会写入 `~/.dsh/bot/workspace/health-alert.txt` 并提示。
- **文件分层建议**：大体积原始视频/音频放在知识库外的本机大文件归档目录（`<工作目录>/media-archive`），主知识库保持轻量纯 Markdown。

## 七、本步验收清单

- [ ] 已确定档位并写入 `state.json` 的 `tier`
- [ ] Tier 0：主库本机 Git 快照提交成功
- [ ] Tier 1（如有）：`defuddle --version` 与 `knap --version` 均有输出
- [ ] 本机备份演练通过：无外置盘直接运行 `dsh-state-backup.sh`（或 Windows 本机打包）成功生成备份包，并解压到临时目录核对可读；如启用了 `restic`，完成 `snapshots` 与临时还原演练且口令已离线备份
- [ ] 全文零具体存储/网盘品牌词，且未将外置存储设为前提
