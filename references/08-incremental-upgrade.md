# 08 · 增量升级（1.0 → 2.0 及以后）

> 首次安装走 `18` 阶段 0–7；**本机底座已存在时优先用 `scripts/update.mjs`（见 `references/20-update-prompt.md`）或本篇手动核对**。不许重跑首次安装流程，不许覆盖学员已有资产。

## 一、触发条件（满足任一即进入本流程）

1. 本机已存在 `state.json`（`~/.dsbot-hive/state.json`，Windows 同理），且 `completedSteps` 已走完首次安装。
2. 学员再次唤醒本 Skill，而 `state.json` 里的 `skillVersion` **低于**本包版本。
3. 学员主动说「升级 / 有没有新版本 / 想加新模块」。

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

学员说「只升必须的」→ 只做 P0 + P1 + P2，其余留到下次。

## 三、P0 · 先备份，再动手（不可跳过）

1. **外部备份**：把 `state.json`、知识库目录、`~/.agents/skills/` 各压一份，落到**数据目录之外**（默认 `~/.dsbot-hive/backups/atb-<日期>/`），记录路径。
2. **前置体检**：跑 `probe`（见 `01`），确认磁盘余量、运行时版本、网络可用。
3. **给回滚命令**：每条升级命令都要配一条回滚命令，写进诊断单给学员看。
4. **等确认**：明说「会发生什么、停多久、怎么退回去」，学员点头才继续。

🔴 **严禁未经确认自动执行**：停宿主、`doctor --fix`、改运行中 `profiles/` 与 `state.json`、卸载/降级、清缓存。清单见 `02` 第五节。

## 四、P1 · 升级宿主与运行时（升级顺序铁律，严防旧插件混搭闪退）

1. **必须按序升级（Node 先达 `>= 22.19`）**：**先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 插件升到兼容的最新版（当前 `0.4.13`，至少 `>= 0.4.12`）→ 把其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）一并升到与当前 DSH 兼容的版本或卸载 → 跑 `preflight.mjs --check-plugin-compat --json` 与 `--check-dsbot-runtime --json` 核对版本与运行态**。
2. **严禁混搭与闪退恢复**：禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件（尤其 `ds-bot 0.3.x` 无 `engines.dsh`、peer 全 `*` 不会被跳过）长期混搭，两者都可能被跳过或闪退；升级 DSH 后若首次启动因旧插件闪退，先走官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。
3. 升完后重读新版自带文档并做三项冒烟（能对话、能读写知识库、能跑命令）；动态检测若报 `restart_required` 再完全退出（Windows 右键右下角托盘退出，勿只点 `×`）重开；失败即用 P0 备份回滚，不在坏版本继续。

## 五、P2 · 升级本 Skill 与迁移 `state.json`

1. 备份旧 Skill 目录与 `state.json`。
2. 整目录覆盖新版本（`SKILL.md` / `references/` / `templates/` / `SKILL.lock` / `versions.manifest.json`）。
3. **迁移 `state.json`**，规则：
   - 保留：`deploymentMode`、`os`、`tier`、`vaultName`、`vaultPath`、`completedSteps` 已完成项。
   - 更新：`skillVersion`（由 `scripts/state-ctl.mjs` 的 `verify-and-advance` / `migrate` 写，AI 不手改；子命令见 `00` 第九节）。
   - 丢弃：已不存在的步骤键（迁移说明里会列）。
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

**升级脚本必须做的事（顺序不能变）**

1. **先备份**：整目录复制到 `~/.dsbot-hive/backups/workbench-<旧版本>-<时间戳>/`，并打印回滚命令；
2. **按指纹逐个判定**（发布包带 `core-manifest.json`，记录每个通用文件的 sha256）：
   - 本地文件的 sha256 == 上一版清单里的值 → 无改动，**直接覆盖**；
   - 不相等 → 说明用户改过 → **跳过**，把新版写到 `.upgrade/conflicts/<路径>`，最后列清单让他自己合；
   - 新版新增的文件 → 直接加；
   - 上一版有、这版没了的文件 → 移到 `.upgrade/removed/`，**不直接删**；
   - 用户自己新增的文件（不在任何清单里）→ **永不触碰**；
3. **跑数据库迁移**：只做「加表 / 加列 / 加索引」，不删不改已有列；
4. **跑自检**：母版单测 + 冒烟（`/api/health` 200、首页 200、无横向溢出）；**失败自动回滚到第 1 步的备份**；
5. **更新 `state.json`** 的 `workbenchVersion` 与升级时间（由脚本写，AI 不手写）。

**必须先讲给学员听的一句话**（升级前说，不是升级后）

> 这次会更新 **X 个通用文件**（界面、组件、后端基础），**跳过 Y 个你自己改过的文件**，你的业务代码和数据一行不动。升级前我会先备份，出错能一条命令退回去。

**脚本用法（已实现，勿手搓覆盖命令）**

```bash
node templates/workbench-shell/scripts/build-manifest.mjs      # 发布方：生成 core-manifest.json
node scripts/upgrade-workbench.mjs --target <工作台> --package <新版> --dry-run   # 先看计划
node scripts/upgrade-workbench.mjs --target <工作台> --package <新版>             # 再执行
```

`--dry-run` 只打计划不写文件；升级前整目录备份到 `~/.dsbot-hive/backups/`（`--backup-dir` 可改），失败自动回滚；没有上一版清单时默认保守（已存在文件一律当改过、只加新增），确认没动过通用层才加 `--assume-pristine`；成功后写回新版清单与 `state.json`，冲突/移除/报告都在 `<target>/.upgrade/`。

**验收**：升级后让他打开工作台看一眼——他自己的业务页面照常、新组件能用；`.upgrade/conflicts/` 里有东西就必须逐条说明，不许"跳过了"却不解释。

## 九、收尾：经验整合与老版本升级体检（必须做）

1. **官方与个人经验整合**：运行 `node <技能目录>/scripts/playbook-merge.mjs --json`（先备份，官方写受管 `_official/` 与整合索引，绝不覆盖 `~/.dsbot-hive/playbook-local/` 个人经验；详见 `references/20-update-prompt.md` 第 5 步）。
2. **老版本升级体检（补装 + 补引导）**：每次升级后必跑 `node <技能目录>/scripts/upgrade-audit.mjs --json`（详见 `20-update-prompt.md` 第 6 步），自动补齐缺装 A 类技能/KB 骨架/绑定并分步补引导缺失项（受限可选 Skill 未装不算缺失，仅经明确授权才从官方源代装），收尾写明「升级体检完成」并留回滚命令；`CHANGELOG.md` 由发版方维护，学员不写。

## 十、验收清单

- [ ] 差异清单出过，学员知道要升级什么、升多久
- [ ] P0：备份落在数据目录之外，回滚命令已给
- [ ] P1：宿主版本 ≥ `min`，升完重读过自带文档，冒烟三项通过
- [ ] P2：`state.json` 已迁移，`skillVersion` 由 `state-ctl.mjs` 更新，知识库完好
- [ ] P3：只装了差异清单内的条目，每条过隔离扫描，版本号实测
- [ ] P4：未删除/覆盖任何学员自有 Bot，角色 Bot 分组按 `bot-roster.json` 1→2→3 对齐，团队记忆只追加
- [ ] P5：新增模块已讲清用法或明确说明可跳过
- [ ] 收尾：已跑 `playbook-merge.mjs`（个人经验零覆盖）与 `upgrade-audit.mjs` 完成补装/补引导，无未确认高危命令
