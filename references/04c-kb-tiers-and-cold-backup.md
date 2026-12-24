# 04c · 知识库档位、本机备份与可选异地副本

> 可把本机受保护目录作为备份落点。安装不会自动备份主库、私密库或工作台。先确认范围，再验证能否恢复。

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

## 四、Tier 2：本地知识库引擎（2.14.0 可用）

- 本地知识库引擎已可用（2.13.0，可选、默认不启用）：`node scripts/kb-engine.mjs index|search|status|verify|digest-candidates|serve`。SQLite FTS5 全文索引（node:sqlite）；无 FTS5 自动降级 LIKE scan。只索引主库，私密库双向隔离，`sensitivity: private` 不入索引；索引在 `~/.dsbot-hive/kb/`（0700，文件含 WAL 0600）。
- 本机回环只读 HTTP（`serve`，127.0.0.1:8790，Bearer token）：`/health` `/search` `/docs/:id` `/inspirations`；在 workbench `adapters.kb.mode=http` 指向它即可，适配器不改。向量检索、队列/编译、私密库检索、MCP 顺延 2.14.0+。
- 每日消化卡候选：`digest-candidates` 只读列候选；`--write-proposals` 只在 `10_Wiki/_Proposed/` 排他新建模板提案，绝不写 `10_Wiki/Digests/`；正文由知识管家按 01 recipe 补全，经本人确认后移入定稿。
- 配置样例见 `templates/kb-engine-config.example.yaml`（真实契约）。- 入库失败时先核对原任务。引擎返回相同任务编号和有效恢复阶段才记为已受理。批量仅提交本批中明确允许重试的失败任务。拒绝、跳过和回执不完整分别列出。超时后先查进度，避免重复提交。收到受理回执不代表入库完成，须核对最终任务、笔记和索引后再确认恢复。
- 视频基础组件告警由管理员手动选择「重新检测」。复检可能调用已配置的模型服务，请先核对授权与费用。未接入服务时保留手动操作。仅当本次返回明确的非空检查项且全部通过，才能报告基础组件正常。识图能力、故障恢复和历史任务另验，复检不会自动安装组件。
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
   按所选范围逐文件核对还原内容，未选择的目录不在快照内。数据库需停写并另验一致性。
2. **不用 restic 时**，在技能目录用 Node 执行以下命令。获得授权后，先暂停所选目录的写入并确认可复制，尤其要关闭正在写入的数据库。示例路径均替换为本机绝对路径，各来源和目标互不重叠，私密库需单独同意。目标父目录应已存在且仅本人可读。快照未加密，不得上传或放在同步目录。
   ```text
   node scripts/vault-backup.mjs create --vault "主库" --private "私密库" --state "进度文件" --workbench "工作台" --out "新快照目录"
   node scripts/vault-backup.mjs verify --from "新快照目录"
   node scripts/vault-backup.mjs restore --from "新快照目录" --out "新演练目录"
   ```
   主库必填，其余范围按需选择。宿主如需一并备份，加 `--host "宿主目录"`。若含链接或特殊文件，先查清来源，改用支持该类文件的备份工具。禁止为通过演练而删改原件。
   逐项核对 `included`（已选）、`excluded`（未选）和各范围文件数（counts）。仅还原命令报告 `restored=true` 时，所选范围才完成逐文件内容比对。退出失败时保留原库，隔离不完整产物，另选新目录重试。文件一致不代表服务可启动，数据库需另做离线可读性验证。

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

- **仅备份宿主目录**。macOS / Linux 使用 `scripts/dsh-state-backup.sh`，下方 Windows 示例也只覆盖宿主。它们均不证明知识库或工作台可恢复。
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
- [ ] 逐项记录宿主、主库、私密库、进度与工作台的实际覆盖，未启用项单列。按 5A 还原至新目录，核对文件并试读，使用加密快照还要确认口令可取。
- [ ] 全文零具体存储/网盘品牌词，且未将外置存储设为前提

## 五、2.14.0 Tier 2 增量能力（可选，缺件 fail-open 回 FTS5）
- 索引 schema v1→v2（只加表/meta：`vec_chunks` / `vec0_chunks`、`vector_mode` / `vector_needs_rebuild` / `vector_built_chunks` 等）；schema 2 与 2.13.0 只读/回退兼容；2.13.0 写回会重置版本并复用 chunk_id → 2.14.0 打开自动降 `vector_mode='fts'`、`needsRebuild=true`，`compile` 以 sha 判 stale 全量重建，hybrid join 三重校验 `chunk_id+path+sha256`。
- 向量检索：`assets/sqlite-vec/<平台>/vec0.*`（MIT，5 平台随包，SHA 见 manifest）；`ext install [--mirror github|cn] [--file <path>]` 显式安装（优先 `--mirror github` 直连 GitHub release；`--mirror cn` 走第三方 `gh-proxy.com`，自动重试 3 次但偶发 TLS 断连，失败时可重试或改用 github 直连；按 manifest SHA 核对，JSON 带 `mirror` 字段）；`search --vector auto|off` 默认 hybrid（RRF：`0.6/(60+rank_f)+0.4/(60+rank_v)`），缺扩展/模型/查询嵌入超时一律回 FTS5。
- 嵌入：`onnx-community/bge-small-zh-v1.5-ONNX`（512d ONNX ~95MB，Apache-2.0）**不随基础包**；`model install [--mirror hf-mirror|modelscope] [--file <dir>]` 逐文件按 manifest SHA-256 校验后原子落盘到 `~/.dsbot-hive/kb-embed/models/bge-small-zh-v1.5/`，并建专用 venv（`~/.dsbot-hive/kb-embed/venv` + `.hive-managed`，pip install onnxruntime tokenizers numpy；`model venv` 可单装）；`compile` 拉起独立子进程（分批事务 + `compile.lock` 崩溃回收）；查询嵌入走常驻 worker（stdin 协议、3s 超时、LRU 64、并发≤2），不阻塞 HTTP。
- 私密库：`private <status|index|search|verify|compile|serve>` 独立 `assertPrivateVault`（只认 `privateVaultPath` 精确 realpath）、独立 `~/.dsbot-hive/kb-private/`（0700/0600）与独立 Bearer token、默认端口 8791；MCP 与工作台默认只暴露 public，不读私密库。
- 知识库 MCP：`kb-engine.mjs mcp` stdio JSON-RPC 2.0，仅 `kb_search`/`kb_get_doc`，由用户自行配置，不自动挂载。
