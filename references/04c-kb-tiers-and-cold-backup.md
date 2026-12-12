# 04c · 知识库档位与加密冷备

## 一、四档渐进（默认纯本机，冷层完全可选）

| 档 | 内容 | 依赖 | 适合谁 |
|---|---|---|---|
| **Tier 0** | Obsidian + 7+1 目录 + 剪藏 + 本机 Git 快照 | **零 Node** | 8 GB 机器、纯小白（**必过底线**） |
| **Tier 1** | 加命令行 + 网页正文抽取（`defuddle`）+ 模板渲染（`knap`） | Node ≥ 20 | 想批量剪藏、批量生成笔记 |
| **Tier 2** | 本地知识库引擎：全文检索、向量检索、每日消化卡 | Node + Python | 库变大、要 AI 精准召回 |
| **Tier 3** | 冷热分离 + `restic` 端到端加密备份 | 外接盘或 NAS | 有外部存储、怕丢 |

**先做 Tier 0，跑顺了再往上加。** 绝大多数人不需要一次性上到 Tier 3。

## 二、Tier 0：零依赖底线

1. Obsidian + 目录骨架（`04b`）+ 剪藏。
2. 本机 Git 快照（不需要远端）：
   ```bash
   cd <仓库路径>
   git init && git add -A && git commit -m "init vault"
   ```
   Windows 用 Git Bash 或装 Git for Windows。
3. 每周一次：`git add -A && git commit -m "weekly"`。有历史就够了，别指望它防硬盘坏。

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

## 五、Tier 3：外接盘 / NAS 加密冷备

**Skill 内不绑定、不提及任何具体品牌**，统一叫 NAS。

### 步骤

1. **先问清三件事**：品牌型号、共享方式（SMB / WebDAV / NFS）、是否已能挂载。
2. **不熟悉该品牌？先联网查官方最新配置步骤**，别凭记忆让用户点。
3. 挂载成功后实测：写一个 64 字节小文件 → 读回 → 删除。失败就先解决挂载，别急着备份。
4. `restic` 初始化（口令走凭据包装，不落明文）：
   ```bash
   restic init --repo "<备份路径>"
   ```
5. 首次备份 + **最小恢复演练（必做）**：
   ```bash
   restic backup "<仓库路径>" --repo "<备份路径>"
   restic snapshots --repo "<备份路径>"
   restic restore latest --target "<临时还原目录>" --repo "<备份路径>"
   ```
   从还原目录里随便打开一篇笔记，确认能读 → 演练通过。

### 口令不进明文的三种做法

| 平台 | 做法 |
|---|---|
| macOS | 存钥匙串，用 `--password-command "security find-generic-password -s <service> -a <account> -w"` |
| Windows | 用 DPAPI 加密后由包装脚本解密，`--password-command` 指向包装脚本 |
| Linux | `secret-tool` 取密码，`--password-command "secret-tool lookup service backup"` |

**强制要求**：口令必须离线备份进用户自己的密码管理器。**丢了口令 = 备份永远打不开**，这一点要明确说。

## 六、备份策略建议

- 频率：每天或每周一次自动；重要改动后手动补一次。
- 保留：最近 7 个日快照 + 4 个周快照，旧快照定期 `forget --prune`。
- 每月做一次恢复演练（只演练，不覆盖现库）。
- 冷层只放**大文件与备份**，不放正在编辑的笔记；热层永远是可读的纯 Markdown。

### 6.2 团队状态（DSH 数据目录）也要备份

绝大多数人只备份知识库，忘了**团队本身**。Bot 配置、群、记忆、定时任务、Skill 状态全在 DSH 数据目录（默认 `~/.dsh`），这份丢了等于所有 Bot 的设定重搭一遍。

- 脚本：`scripts/dsh-state-backup.sh`（装了 `restic` 走加密增量，没装则降级 `tar.gz` 明文，仅限私有盘）
- 触发：macOS 用 `templates/autostart/macos-state-backup.plist.tmpl`（默认每天 03:10）；Linux 用 systemd timer；Windows 可在 WSL 里跑同一个 `.sh`，或用任务计划程序跑一行 `Compress-Archive -Path "$env:USERPROFILE\.dsh" -DestinationPath "\\NAS\备份\dsh-state-$(Get-Date -f yyyyMMdd).zip"`
- 必设变量：`BACKUP_DEST`（NAS 或外接盘根目录）、`RESTIC_REPO`、`RESTIC_PWCMD`、`SMB_URL`（NAS 掉线时自动重挂一次）

**配套每日体检**：`scripts/dsh-health-check.sh` + `templates/autostart/macos-health-check.plist.tmpl`，每 30 分钟查三件事——Web 服务是否活着、备份是否超过 48 小时没更新、磁盘余量是否低于 10%。**只有异常才弹通知**，同时把告警写进 `~/.dsh/bot/workspace/health-alert.txt`，Bot 下次对话能直接读到。

**一句话原则**：知识库是“内容资产”，DSH 数据目录是“团队资产”，两样都得有自动备份，缺一样都算没做防灾。

## 七、本步验收清单

- [ ] 已确定档位并写入 `state.json` 的 `tier`
- [ ] Tier 0：Git 快照能提交成功
- [ ] Tier 1（如有）：`defuddle --version` 与 `knap --version` 都有输出
- [ ] Tier 3（如有）：挂载实测通过；`restic snapshots` 能列出；**恢复演练成功并打开过一篇笔记**
- [ ] 口令已离线备份到密码管理器，用户口头确认
- [ ] 全文没有出现任何具体 NAS 品牌词
