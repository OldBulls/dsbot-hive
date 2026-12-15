## 一、这张表解决什么

学员常问两件事：**「这个能力我该装什么」**和**「装完挂给哪个 Bot」**。这两个问题的答案不在清单里翻，看这张表。

分三类：

- **A 类 可直接装**：许可清晰，`node scripts/install-skills.mjs --all` 一条命令搞定；
- **B 类 不打包但强烈建议自装**：许可禁止再分发或需自有密钥，**你自己去官方渠道拿**，装上就能拥有和作者一样的能力；
- **C 类 按需**：只在你真做那类活时装，不装不影响底座。

## 二、按能力找 Skill

| 你想要的能力 | 该装什么 | 类别 | 挂给哪个 Bot |
|---|---|---|---|
| 让 Bot 能真正「看」视频（抽帧、字幕、拆竞品结构） | `watch` + `yt-dlp-watch` | A + A | 📚知识管家、📝爆款文案 |
| 口播成片（不装额外工具） | `kelip-edit`（决策）+ `hyperframes` / `remotion`（渲染） | A | 🎬视频剪辑 |
| 剪辑决策（哪句切、配什么画面、提前几帧） | `kelip-edit` | A（第三方 MIT，须署名） | 🎬视频剪辑 |
| 用代码渲染视频（不靠视频模型） | `hyperframes` | A | 🎬视频剪辑 |
| 做产品宣传片、镜头卡与音效对齐 | `video-shotcraft` | A | 🎨视觉设计 |
| 高质感界面 / 工作台 / H5 | `finesse-brief` + `finesse-ui` | A + A | 🎨视觉设计、💻全栈研发 |
| 管知识库（双链、Bases、命令行） | Obsidian 官方技能包（7 套） | A | 📚知识管家 |
| 长文档分册治理 | `better-notes` | A | 📚知识管家 |
| 网页正文提取 / 模板化出笔记 | `defuddle` + `knap` | A + A | 📚知识管家 |
| 网页剪藏进知识库 | `obsidian-clipper`（浏览器扩展） | B | 📚知识管家（浏览器侧） |
| **操控浏览器、复用登录态做采集与预填** | `ego-browser`（ego-lite） | B | 📡社媒运营、🎯知乎增长 |
| **SEO / 营销心理学结构** | `marketing-copy-psychology` | B | 📝爆款文案、💡增长策划 |
| **去 AI 味、人味改写** | `lieflat-less-ai-tone` | B（CC BY-NC，禁商用分发） | 📝爆款文案 |
| **团队级多会话容量治理** | `session-resource-governor` | C（作者改编，学员通常用不到） | 无（作者自用） |
| **音效素材检索（点击/成功/错误音）** | `sfxmint` | B（免费 CC0 素材库 API） | 🎬视频剪辑 |
| **听音频判断混音好坏** | `earshot` | B | 🎬视频剪辑 |
| **给视频加一层音效设计** | `sound-effects` | B | 🎬视频剪辑 |
| **软件逆向 / 安装包分析** | `reverse-engineer-anything` | C | 无特定 |
| **工程纪律（先探后建、跑过才算）** | `engineering-discipline` | C | 💻全栈研发 |

## 三、B 类怎么装（都得自己去官方渠道）

**通用原则**：B 类不许打包进本仓库，只能你自己装；装完 **能力与作者本机一致**，不会因为「不在包里」而缩水。

| Skill | 从哪拿 | 注意 |
|---|---|---|
| `ego-browser` | https://lite.ego.app/ 下载 ego lite，首次运行完成引导后 `ego-browser --version` 能打印即成功 | 无 LICENSE 声明，仅个人使用；它会复用你已登录的浏览器 |
| `obsidian-clipper` | Obsidian 社区插件市场搜 Clipper，或用官方离线包并核对 sha256 | 装完在 Obsidian 设置里配一下模板 |
| `lieflat-less-ai-tone` | 作者发布页自行获取 | **CC BY-NC 4.0**：非商用、要署名，禁止打包进付费课程 |
| `marketing-copy-psychology` | 上游 `coreyhaines31/marketingskills`（MIT） | 本仓库锁表里这条的路径待补，补上后 `install-skills --all` 会自动收录 |
| `sfxmint` | https://sfxmint.com（免费额度：未注册 20 查/5 下，注册后 100 查/20 下） | **它是音效素材库，不做音乐与人声**；要 BGM 另找 CC0 曲库或用 `bgmgen` |
| `earshot` / `sound-effects` / `engineering-discipline` / `reverse-engineer-anything` | 各自作者渠道 | 无 LICENSE 声明，视为保留权利，只自行了解 |
| `remotion` | `remotion-dev/remotion` | **Remotion License**：个人免费，公司商用需购买授权；不随包分发 |
| `dbskill`（dbs 系列） | 作者渠道 | 自定义条款，**明确禁止再分发/进合集/进付费课程**，只能自己用 |

## 四、2.0 分清两件事：本机技能 vs DS Bot 共享能力（别混）

| 类型 | 放哪 / 怎么配 | 是否要逐个挂给 Bot | 例子 |
|---|---|---|---|
| **本机技能（Skills）** | 装进全局目录 `~/.agents/skills/<名字>/`（Windows：`%USERPROFILE%\.agents\skills\<名字>\`），目录内须有 `SKILL.md`（其中 `dsbot-hive` 亦可通过 DSH 插件索引安装，二选一勿重复） | **不需要逐个挂**——所有 Bot 全局自动发现；上表「挂给哪个 Bot」指该技能由谁主用（单角色指令聚焦 3–6 个，避免贪多降准） | `dsbot-hive`、`kelip-edit`、`watch`、Obsidian 技能包 |
| **DS Bot 共享能力（Capabilities）** | 在 DS Bot 里经 `save_capability` 或「设置 → 连接 → 连接器」登记 | **需要按需 `attach_capability`** 挂给指定 Bot | 远程 MCP（如 `xpan-mcp`，挂主助理与 `📚知识管家`） |

**装完验收两步**：① 核对 `~/.agents/skills/<名字>/SKILL.md` 存在；② 让对应主用 Bot 说一句会触发的话（例如「帮我看这个视频讲了什么」），它能自动发现并调起即生效。

### 权限人工点选清单（与阶段 5 / `18b` 口径一致）

DS Bot 不允许任何 Bot 修改权限，新建 Bot 也不会继承主 Bot 权限。10 个新 Bot 建完后须由用户手动点选——路径：**设置 → Bots → 选中 Bot → 权限 → 全部选「完全权限」**：
`💻全栈研发`、`🚨对抗审计`、`📐系统架构`、`📚知识管家`、`💡增长策划`、`📝爆款文案`、`🎨视觉设计`、`🎬视频剪辑`、`📡社媒运营`、`🎯知乎增长`（含主助理共 11 位全「完全权限」，只读/只审边界靠指令约束）。

## 五、和作者本机的差异怎么解释

作者本机装了一些**不能分发**的技能（上表 B 类）。这不是「付费解锁」，而是许可限制：**你能装的它都能装，只是得自己去拿**。装齐之后，你的能力与作者本机一致；差别只在你自己积累的数据与业务口径。

## 六、验收

- [ ] A 类：`node scripts/install-skills.mjs --all` 跑完，`~/.agents/skills/` 下各技能均有 `SKILL.md` 且 Bot 能全局自动发现
- [ ] B 类：至少装了 `ego-browser`（做自媒体几乎必需）
- [ ] 共享能力（远程 MCP）仅按需 `attach_capability` 挂给对应 Bot，未与本机技能混淆
- [ ] 10 个新 Bot 已由用户在设置页全部手动设为「完全权限」
