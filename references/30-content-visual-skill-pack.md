# 30 · 用十个技能改稿、配图和检查口播

> 已经有初稿时，从下表选任务。五个 A 类技能可按需选装。另五个属于受限的 `dbskill`，按需授权。
> 命令在底座技能根目录中运行。找不到目录时，请主助手按[分册 00](00-deployment-fork.md)定位。

## 一、按任务选技能

| 你想做什么 | 技能 | 类别 |
|---|---|---|
| 删套话、校对事实、标出缺少出处的数字 | `copy-editing` | A |
| 为文章或视频设计一张封面 | `baoyu-cover-image` | A |
| 标出正文需要插图的位置，逐段设计配图 | `baoyu-article-illustrator` | A |
| 把流程、对比或数据整理成信息图 | `baoyu-infographic` | A |
| 把一篇笔记拆成有先后顺序的小红书套图 | `baoyu-xhs-images` | A |
| 检查读者在哪个情境下会产生共鸣 | `dbs-resonate` | B |
| 让标题、封面和导语回应同一个读者需求 | `dbs-title-cover-intro` | B |
| 检查容易误导读者或触及平台规则的表述 | `dbs-content-risk-check` | B |
| 将定稿排成适合公众号阅读的 HTML | `dbs-wechat-html` | B |
| 检查口播逐字稿的逻辑跳跃和观众可能划走的位置 | `dbs-script-flow` | B |

## 二、先装需要的部分

**A 类可自动安装。** 四个配图技能和原版审校技能采用 MIT 许可。已运行过新版 `--all` 的学员无需重复安装。只补这五个时运行

```bash
node scripts/install-skills.mjs --only baoyu-cover-image,baoyu-article-illustrator,baoyu-infographic,baoyu-xhs-images,copy-editing
```

命令默认跳过同名目录。已有旧版时，先备份自己改过的文件，再请主助手核对版本和差异。安装完可核对每项的 `SKILL.md`。运行 `node scripts/install-skills.mjs --list` 看到的是可选清单，不能据此判断安装成功。

**B 类按需授权。** 请先让主助手展示官方来源、许可摘要与准备安装的技能名。你可以拒绝，或只同意其中几项。未明确同意时跳过，不影响底座使用。

`dbskill` 采用自定义条款，允许本机个人或自有业务使用，可交付创作成果。禁止再分发技能文件、打包进课程或合集、收费提供技能。上游 4.5.0 有 40 个技能目录（含总控），锁表重点列 18 项。只有你已阅读许可并明确同意安装下列五项后，主助手才能执行

```bash
node scripts/install-skills.mjs --install-restricted dbs-resonate,dbs-title-cover-intro,dbs-content-risk-check,dbs-wechat-html,dbs-script-flow --user-authorized
```

只授权部分时保留对应名称即可。不要用上游的全装命令代替按项安装。受限项从官方源安装到你本机，底座不附带原文件。

## 三、把技能串起来

### 文案打磨

`dbs-resonate` → `copy-editing` → `dbs-content-risk-check` → `dbs-wechat-html`

先诊断读者需求，再由一个主技能改稿。风险检查通过后，公众号稿件才进入排版。按[分册 32](32-skill-collaboration-and-selection.md)取舍，成稿无需重复改写。受限项未装时可人工完成对应步骤。

若非商用稿只需调整语气，可用 `lieflat-less-ai-tone` 替换 `copy-editing` 主改，不能让两者轮流覆盖原稿。前者须单独授权，按 CC BY-NC 4.0 署名 `shiujan`。商用稿不用该技能。

从 `copy-editing` 2.2.5 起，具体数字必须有可核实来源。比如只知道“节省时间”，不能自行写成“每周省四小时”。可在草稿中标记 `[NEED: verified hours saved per week]`，发布前补齐可核查的依据或删去数字。

### 封面与配图

`dbs-title-cover-intro` → `baoyu-cover-image` / `baoyu-article-illustrator` / `baoyu-infographic` / `baoyu-xhs-images`

先定标题和导语，再按图种选一项。没有标题技能时，直接提供定稿标题和读者需求。请助手先按[分册 13](13-image-generation-capability.md)探测并选择生图通道。优先复用可用的原生 `imagegen` 或已登录的 `codex-cli`。不默认启用 `baoyu-image-gen` 的密钥通道。没有生图能力时可先做构图和提示词，不能把提示词当成成图。

### 口播脚本

`dbs-script-flow` → `kelip-edit`

先在逐字稿里标出前后不连贯、观众可能划走的句子，再把修订稿和口播时间戳交给剪辑助手安排切点。没有前一项时可自行校稿。剪辑技能属于已有 A 类，详见[分册 16](16-skill-attachment-matrix.md)。
