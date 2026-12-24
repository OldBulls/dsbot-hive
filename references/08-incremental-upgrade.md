# 08 · 增量升级（1.0 → 2.0 及以后）

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。 `node scripts/update.mjs flow --json` 仅供核对后只读诊断。 初装、续装读 18，不覆盖任何已有资产。

## 一、助手收到增量计划后核对以下情况

1. 本机已存在 `state.json`（`~/.dsbot-hive/state.json`，Windows 同理），且 `completedSteps` 已走完首次安装。
2. 学员再次唤醒本 Skill，而 `state.json` 里的 `skillVersion` **低于**本包版本。
3. 同版本也要复查清单、磁盘和能力遗漏，不能按版本号结束。

**第一步永远是比对，不是安装：**

```text
state.json(skillVersion)  vs  versions.manifest.json(skillVersion)
state.json(tier/vaultPath) vs  本机现场（目录是否还在、仓库是否还能打开）
SKILL.lock(revision)      vs  本机已装外部 Skill 的实际 commit
bot-roster.json(version)  vs  list_bots 实际在用的 Bot 阵型
```

## 二、先出一份「增量差异清单」给学员看

格式固定，**不超过一屏**：

| 项 | 当前 | 目标 | 优先级 | 影响范围 |
|---|---|---|---|---|
| 本 Skill | 1.0.0 | 2.0.0 | P2 | 能力与文档，不动数据 |
| 宿主 / 插件 | 0.3.0-rc.2 | 0.3.0-rc.2 | P1 | 运行时，可能需重启 |
| 外部 Skill（新增） | — | +2 条 | P3 | 只增不删 |
| 外部 Skill（commit 变更） | 旧 commit | 新 commit | P3 | 需重新隔离扫描 |
| Bot 阵型 | 5 位 | 11 位 | P4 | 只增不删 |
| 新增模块 | — | 工作台槽位 | P5 | 可选，不装也能用 |

只做必须项时以回执的必需项为准，用户暂缓的必需项仍列未完成。

## 三、P0 · 先备份，再动手（不可跳过）

1. **只读盘点**：列出状态、知识库、技能和工作台的备份范围与数据目录外的备份位置。
2. **前置体检**：跑 `probe`（见 `01`），确认磁盘余量、运行时版本、网络可用。
3. **给恢复说明**：每条升级命令都要配一条恢复说明，写进诊断单给学员看。
4. **等确认**：说明影响、停机与恢复方法，获准后才备份，核验成功再变更。

🔴 **严禁未经确认自动执行**：停宿主、`doctor --fix`、改运行中 `profiles/` 与 `state.json`、卸载/降级、清缓存。清单见 `02` 第五节。

## 四、P1 · 升级宿主与运行时（升级顺序铁律，严防旧插件混搭闪退）

1. **必须按序升级（Node 先达 `>= 22.19`）**：**先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 插件升到兼容的最新版（版本示例 `0.4.13`，至少 `>= 0.4.12`）→ 把其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）一并升到与当前 DSH 兼容的版本或卸载 → 跑 `preflight.mjs --check-plugin-compat --json` 与 `--check-dsbot-runtime --json` 核对版本与运行态**。
2. **严禁混搭与闪退恢复**：禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件（尤其 `ds-bot 0.3.x` 无 `engines.dsh`、peer 全 `*` 不会被跳过）长期混搭，两者都可能被跳过或闪退；升级 DSH 后若首次启动因旧插件闪退，先走官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。
3. 升完后重读新版自带文档并做三项冒烟（能对话、能读写知识库、能跑命令）；动态检测若报 `restart_required` 再完全退出（Windows 右键右下角托盘退出，勿只点 `×`）重开；失败即用 P0 备份回滚，不在坏版本继续。

## 五、P2 · 升级本 Skill 与迁移 `state.json`

1. 备份旧 Skill 目录与 `state.json`。
2. 只用已核稳定发行，预演并保护用户改动，备份后验证还原。
3. **迁移 `state.json`**，规则：
   - 保留：`deploymentMode`、`os`、`tier`、`vaultName`、`vaultPath`、`completedSteps` 已完成项。
   - 更新：`skillVersion`（仅由 flow 最终验收后写，AI 不手改；子命令见 `00` 第六节）。
   - 保留旧键并补充映射，不能替代实测。
4. 迁移后**重新验真**：知识库还能打开、目录还在、笔记没被动过。
5. 学员在读课次不匹配时，按 `CHANGELOG.md` 兼容矩阵提示，不强行推进。

## 六、P3 · 只增量拉取外部 Skill / 插件 / CLI

**只碰差异清单里列出的条目，一个都不多装。**

1. 读 `SKILL.lock`，逐条比对：
   - 本机没装 + 在锁表内 + 许可允许 → 可装。
   - 已装但 commit 不同 → 升级（重新走隔离扫描，不直接覆盖）。
   - 不在锁表内 → **不装**，先进锁表并过审查。
   - 标记 `RESTRICTED-NO-BUNDLE` → **永不随包分发、`--all` / `--only` 拒绝**；仅在用户阅读许可并明确授权后，可运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized` 从官方上游装到用户本机（体检中视为可选项，未装不算缺失）。
2. 每条安装前过 `skill-guard` 隔离扫描（`05` 第二节），命中即停。
3. CLI 按清单升级（如网页抽取、模板渲染、备份工具），`optional: true` 的装不上就跳过并记录。
4. 升级完各跑一次 `--version` 验证，把真实输出记进报告。

## 七、P4 · Bot 阵型、分组同步与团队记忆（只增不删）

1. 先 `list_bots`，拿到学员**真实在用的**阵型；🔴 **绝不删除、绝不覆盖**学员已有的、自建的专属 Bot，不改它们的名字、角色、模型、指令与技能。
2. **同步角色 Bot 分组与位置（详见 `references/20-update-prompt.md` 第 4 步）**：读新版 `bot-roster.json` 的 `sections`，按 `1️⃣人知识库` → `2️⃣研发小组` → `3️⃣内容小组` 的 **1→2→3 顺序**仅对现有角色 Bot 调 `update_bot(bot=..., section="<准确分组名>")`（主助理跳过不分组；5 人核心团队仅第 1、2 组，不建空的第 3 组 `3️⃣内容小组`；找不到的跳过）；顺序偏差或旧空分组提示用户在侧栏用「上移分组 / 下移分组」或「解散分组」自行整理，严禁强删。
3. 逐位确认后再增量创建本次新增的通用 Bot（按 `[1Emoji][2字领域][2字职能]` 命名并带对应 `section`，一次问一个不批量建）；团队记忆**只追加新铁律**，不改已确认旧条目。

## 八、P5 · 新模块接入与讲清用法

1. 只针对**本次新增**的模块（例如未来工作台、新目录、新档位），不重讲装过的。
2. 一步步带配，每步 1–3 行指令，做完即验真（见 `06` 的挂载流程）。
3. **讲清用法再收工**：这个模块干什么、什么时候用、不装会怎样（默认能跳过就明说可跳过）。
4. 校验通过后，**由脚本**更新 `state.json`：`skillVersion`、模块字段、`verifiedAt`。AI 不手写。

## 八点五、P5.5 · 工作台升级（只覆盖通用层，绝不动业务层）

**背景**：已经有人装过旧版工作台并在上面写了业务。直接覆盖整目录＝抹掉他的活；不升级＝拿不到新能力。所以要按「文件指纹」判断该不该覆盖。

**分层约定**（升级脚本按这个判断）

| 层 | 典型路径 | 升级时 |
|---|---|---|
| 通用层 | `src/http/`、`src/lib/`、`src/db.mjs`、`src/server.mjs`、`public/tokens.css`、`public/components/` | **可覆盖**，但先比对指纹 |
| 业务层 | `src/routes/`、`src/modules/`、`public/pages/`、`config.json` | **永不覆盖**，只补新增默认项 |
| 数据层 | `data/*.sqlite`、`uploads/` | 只跑迁移，不覆盖、不删除 |


**当前执行入口**

先按分册 20 在正式技能根运行 `node scripts/update.mjs flow --json`。默认只读，显式 --target 可重复，和已登记目标合并。逐目标核版本、清单和磁盘。仅生成时间变化不重复写入。先列计划与备份位置，当前仅供核对，写入须通过官方版本清单核对与本人确认，无法绑定时停止。

1. 一代工作台按既有迁移器执行，外部备份、数据库校验和切换。未知代数或存在中断标记，先核对原目录、迁移记录及备份，禁止直接重装。
2. 二代将受影响文件备份到目标外，记录 recovery.json。只覆盖旧清单与安装记录相符且本地未改的通用文件。新增同名、已改退役、无可靠基线的差异保留本地。对照备份 original 和新版 candidate，说明影响。请本人决定如何迁移定制，未合并不升基线。新旧完全相同的文件不重复写入。
3. 写失败按本次备份逆序恢复。遇断电先核对 .workbench/upgrade-pending.json 指向的备份。逐项对照 recovery.json 的 before 与 after，仅在当前哈希仍等于本次写入值时恢复原件，新增项先另存移出。遇其他改动停止，恢复核验完成并经本人同意才归档标记。禁止整目录覆盖。
4. 核实际配置端口与服务版本；缺迁移时请本人停服备份并按工作台官方流程迁移、启动，复查迁移台账和健康。自测与实际端口健康分开验收。运行中服务、账号配置、自定义端口和业务代码不得擅动。
5. 分目标报告差异和备份路径，重跑入口复核。补齐全局必需项前不写完成版本。

### 八点六、升级备份完整性（2.15.0）

- 工作台升级/回滚与 `update.mjs` 的全目录备份改用自研 `scripts/lib/copy-tree.mjs` 的 `copyTree`（不再用 `fs.cpSync`）：先出复制计划（`planDigest`），复制完逐项后置校验（`verified:'exact'|'subset'`），失败抛 `COPY_INCOMPLETE`，不会再「悄悄少复制」。
- 每份备份根目录写 `.hive-backup-tree.json`：`{schema:1, createdAt, planDigest, files, dirs, bytes, links, dereferenced}`。`verifyBackup(backupDir)` 会重扫并对照 `planDigest/files/bytes`（清单自身不进摘要），不符即 `rollbackOk:false`，不再静默成功。**不要手工改这份清单**；源树自带同名文件会被 `BACKUP_MANIFEST_COLLISION` 拒绝。
- 回滚（`rollback`）先 `verifyBackup`，再 `copyTree(..., {exclude:['.hive-backup-tree.json']})` 把备份恢复回 target（不把清单写回 target 根），随后照旧把 `addedFiles` 移进 `.upgrade/rollback-<stamp>/` 归档。备份缺件 → 明确失败且不改动目标。
- 旧版（2.13/2.14 生成、没有 `.hive-backup-tree.json`）备份仍可回滚，只给 `BACKUP_TREE_MISSING` 警告（不宣称完整性已核对，也不拒绝兼容回滚）。
- 链接（`links:'verbatim'`）在无建链接权限的机器上会降级为 dereference，计 `dereferenced` 并打 `COPY_LINK_DEREFERENCED` 警告；`install-skills` 的技能包用 `links:'error'`，遇链接直接 `COPY_LINK_REJECTED`。

## 九、收尾：经验整合与老版本升级体检（必须做）

1. **官方与个人经验整合**：先 --dry-run，再经授权运行 `node <技能目录>/scripts/playbook-merge.mjs --json`（先备份，官方写受管 `_official/` 与整合索引，绝不覆盖 `~/.dsbot-hive/playbook-local/` 个人经验；详见 `references/20-update-prompt.md` 第 5 步）。
2. **老版本升级体检（补装 + 补引导）**：每次升级后必跑 `node <技能目录>/scripts/upgrade-audit.mjs --json`（详见 `20-update-prompt.md` 第 6 步），经确认补齐缺装 A 类技能/KB 骨架/绑定并分步补引导缺失项（受限可选 Skill 未装不算缺失，仅经明确授权才从官方源代装），仅 flow 最终完成才能写明「升级体检完成」并留恢复说明；`CHANGELOG.md` 由发版方维护，学员不写。

## 十、验收清单

- [ ] 差异清单出过，学员知道要升级什么、升多久
- [ ] P0：备份落在数据目录之外，恢复说明已给
- [ ] P1：宿主版本 ≥ `min`，升完重读过自带文档，冒烟三项通过
- [ ] P2：`state.json` 已迁移，`skillVersion` 由 flow 核验后更新，知识库完好
- [ ] P3：只装了差异清单内的条目，每条过隔离扫描，版本号实测
- [ ] P4：未删除/覆盖任何学员自有 Bot，角色 Bot 分组按 `bot-roster.json` 1→2→3 对齐，团队记忆只追加
- [ ] P5：新增模块已讲清用法或明确说明可跳过
- [ ] 收尾：已跑 `playbook-merge.mjs`（个人经验零覆盖）与 `upgrade-audit.mjs` 完成补装/补引导，无未确认高危命令

### 实盘复验
- 每个工作台独占配置端口，须逐个核对监听进程、启动时间、目录和清单指纹。相同端口或重复进程不通过。临时目录已被占用时先查明归属，禁止移动另一工作台。
- 配置指定的数据库缺失时先定位备份并在副本核完整性和迁移记录，未证则保持现状。
- 依赖安装回执记录锁定来源、提交和技能文件摘要。旧副本无回执或本地内容有变化时保留原目录，先经授权将锁定版装到独立目录，对照并备份后再由本人决定是否切换，不强制覆盖。
